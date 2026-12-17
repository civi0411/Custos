import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Check, FileDiff, GitBranch, GitMerge,
  Layers, Loader2, Pin, Plus, RefreshCw, ShieldCheck, X,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { BlackboardArtifactRecord } from '@/api/shared_capabilities_client';
import { useOptionalStage } from '@/components/stage/StageContext';
import { getErrorMessage } from '@/lib/utils';

import { emitAppEvent } from '@/lib/appEvents';
export const BLACKBOARD_KINDS = [
  'plan_spec', 'interface_contract', 'code_patch', 'test_verdict', 'research_evidence', 'dataset_handle',
] as const;

const KIND_STYLE: Record<string, string> = {
  plan_spec: 'border-state-info/35 bg-state-info/10 text-state-info',
  interface_contract: 'border-task-blocked/35 bg-task-blocked/10 text-task-blocked',
  code_patch: 'border-workbench-accent/35 bg-workbench-accent/10 text-fg-editor',
  test_verdict: 'border-task-active/35 bg-task-active/10 text-task-active',
  research_evidence: 'border-state-info/35 bg-state-info/10 text-fg-editor',
  dataset_handle: 'border-task-active/35 bg-task-active/10 text-task-active',
};

export interface WorktreeCandidateInput {
  workspaceId: string; label?: string; branch?: string; targetBranch?: string; status?: string; verifierStatus?: string;
}

function countDiffLines(diff: string): { add: number; del: number } {
  if (!diff) return { add: 0, del: 0 };
  let add = 0, del = 0;
  for (const line of diff.split('\n')) {
    if (line.startsWith('+') && !line.startsWith('+++')) add += 1;
    else if (line.startsWith('-') && !line.startsWith('---')) del += 1;
  }
  return { add, del };
}

export const BlackboardArtifactBar: React.FC<{
  roomId?: string; taskId?: string; workspaceId?: string; authorPersonaId?: string;
}> = ({ roomId, taskId, workspaceId, authorPersonaId }) => {
  const stage = useOptionalStage();
  const [artifacts, setArtifacts] = useState<BlackboardArtifactRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [kind, setKind] = useState<string>('plan_spec');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [error, setError] = useState<string | null>(null);

  const openInStage = useCallback(
    (art: BlackboardArtifactRecord) => {
      setSelectedId(art.id);
      if (stage) {
        void stage.open({
          key: `bb-${art.id}`,
          artifactId: art.id,
          title: art.title,
          kind: art.kind === 'code_patch' ? 'diff' : 'markdown',
          domain: art.kind,
          content: art.content,
          digest: art.summary,
          version: art.version ?? 1,
          source: 'blackboard',
          taskId: art.task_id ?? taskId,
          roomId: art.room_id ?? roomId,
          workspaceId: art.workspace_id ?? workspaceId,
          authorPersonaId: art.author_persona_id ?? undefined,
        });
      }
    },
    [roomId, stage, taskId, workspaceId],
  );

  const loadArtifacts = useCallback(async () => {
    if (!roomId && !taskId) { setArtifacts([]); return; }
    try {
      const res = await daemonClient.shared.listBlackboardArtifacts({ room_id: roomId, task_id: taskId, limit: 24 });
      setArtifacts(Array.isArray(res.artifacts) ? res.artifacts : []);
      setError(null);
    } catch {}
  }, [roomId, taskId]);

  useEffect(() => {
    setSelectedId(null);
    setPinOpen(false);
    void loadArtifacts();
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type === 'blackboard_updated') {
        if ((!ev.room_id && !ev.task_id) || (roomId && ev.room_id === roomId) || (taskId && ev.task_id === taskId)) {
          void loadArtifacts();
        }
      }
    });
    return () => unsub();
  }, [loadArtifacts, roomId, taskId]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await daemonClient.shared.publishBlackboardArtifact({
        kind, title: title.trim(), summary: summary.trim() || title.trim(), content: content.trim(),
        room_id: roomId, task_id: taskId, author_persona_id: authorPersonaId || 'owner', workspace_id: workspaceId,
      });
      setTitle(''); setSummary(''); setContent(''); setPinOpen(false);
      await loadArtifacts();
      if (res.artifact?.id) setSelectedId(res.artifact.id);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not pin blackboard artifact'));
    } finally {
      setSaving(false);
    }
  };

  if (!roomId && !taskId) return null;

  return (
    <div className="border-b border-border-subtle/70 bg-surface-1/55 px-4 py-1.5 text-[11px]">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wide text-fg-muted shrink-0 mr-1">
          <Layers className="size-3 text-task-active shrink-0" />
          Blackboard {artifacts.length > 0 && <span className="text-fg-subtle">({artifacts.length})</span>}
        </span>
        {artifacts.length === 0 ? (
          <span className="text-[10.5px] text-fg-subtle truncate">
            Shared typed specs, contracts &amp; test verdicts across agents
          </span>
        ) : (
          artifacts.map((art) => {
            const active = selectedId === art.id;
            const tone = KIND_STYLE[art.kind] || 'border-border-subtle bg-surface-2 text-fg-editor';
            return (
              <button
                key={art.id}
                type="button"
                aria-pressed={active}
                onClick={() => openInStage(art)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] transition cursor-pointer shrink-0 ${
                  active ? 'ring-1 ring-fg-editor/30 ' + tone : tone + ' opacity-90 hover:opacity-100'
                }`}
              >
                <span className="font-mono text-[10px] font-semibold">{art.kind}</span>
                <span className="max-w-[150px] truncate text-fg-editor">{art.title}</span>
              </button>
            );
          })
        )}
        <button
          type="button"
          onClick={() => setPinOpen((v) => !v)}
          className="ml-auto inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2/80 px-2 py-0.5 text-[10.5px] font-medium text-fg-editor hover:bg-surface-3 cursor-pointer shrink-0 transition"
        >
          {pinOpen ? <X className="size-3" /> : <Plus className="size-3" />}
          <span>{pinOpen ? 'Cancel' : 'Pin Artifact'}</span>
        </button>
      </div>

      {pinOpen && (
        <form onSubmit={handlePublish} className="mt-2 rounded-lg border border-border-subtle bg-surface-1 p-2.5 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Blackboard artifact kind"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              className="rounded-md border border-border-subtle bg-surface-2 px-2 py-1 font-mono text-[10.5px] text-fg-editor"
            >
              {BLACKBOARD_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            <input
              type="text" value={title} onChange={(e) => setTitle(e.target.value)}
              placeholder="Artifact title (e.g. Auth Token Contract v1)"
              className="flex-1 min-w-[180px] rounded-md border border-border-subtle bg-surface-0 px-2.5 py-1 text-[11px] text-fg-editor"
            />
            <input
              type="text" value={summary} onChange={(e) => setSummary(e.target.value)}
              placeholder="1-line summary (optional)"
              className="flex-1 min-w-[160px] rounded-md border border-border-subtle bg-surface-0 px-2.5 py-1 text-[11px] text-fg-editor"
            />
          </div>
          <textarea
            rows={3} value={content} onChange={(e) => setContent(e.target.value)}
            placeholder="Structured specification, interface schema, patch notes, or verdict…"
            className="w-full rounded-md border border-border-subtle bg-surface-0 p-2 font-mono text-[11px] text-fg-editor"
          />
          {error && <p className="text-[10.5px] text-task-failed">{error}</p>}
          <div className="flex items-center justify-end">
            <button
              type="submit" disabled={saving || !title.trim() || !content.trim()}
              className="inline-flex items-center gap-1 rounded-md bg-fg-editor px-2.5 py-1 text-[10.5px] font-medium text-canvas hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              {saving ? <Loader2 className="size-3 animate-spin" /> : <Pin className="size-3" />}
              Pin to Blackboard
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export const ParallelWorktreeMatrix: React.FC<{
  candidates: WorktreeCandidateInput[];
  onOpenWorkspace?: (workspaceId?: string) => void;
}> = ({ candidates, onOpenWorkspace }) => {
  const stage = useOptionalStage();
  const uniqueInputs = useMemo(() => {
    const map = new Map<string, WorktreeCandidateInput>();
    for (const c of candidates) if (c.workspaceId && !map.has(c.workspaceId)) map.set(c.workspaceId, c);
    return Array.from(map.values());
  }, [candidates]);

  const workspaceIdsKey = uniqueInputs.map((c) => c.workspaceId).join('|');
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [mergingId, setMergingId] = useState<string | null>(null);
  const [mergedIds, setMergedIds] = useState<Record<string, string>>({});
  const [mergeError, setMergeError] = useState<string | null>(null);

  const loadComparison = useCallback(async () => {
    if (uniqueInputs.length < 2) { setRows([]); return; }
    setLoading(true);
    try {
      const res = await daemonClient.compareCandidates({ workspace_ids: uniqueInputs.map((c) => c.workspaceId) });
      setRows(Array.isArray(res?.candidates) ? res.candidates : []);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [uniqueInputs]);

  useEffect(() => {
    void loadComparison();
    if (uniqueInputs.length < 2) return;
    const onMutated = () => { void loadComparison(); };
    window.addEventListener('custos:workspace-mutated', onMutated);
    return () => window.removeEventListener('custos:workspace-mutated', onMutated);
  }, [loadComparison, workspaceIdsKey, uniqueInputs.length]);

  const overlapByWorkspace = useMemo(() => {
    const fileOwners = new Map<string, string[]>();
    const touchedOf = (r: any) => new Set<string>([
      ...(r.modified_files ?? []), ...(r.untracked_files ?? []), ...(r.deleted_files ?? []),
    ]);
    for (const r of rows) for (const f of touchedOf(r)) fileOwners.set(f, [...(fileOwners.get(f) ?? []), r.workspace_id]);
    const result = new Map<string, string[]>();
    for (const r of rows) result.set(r.workspace_id, Array.from(touchedOf(r)).filter((f) => (fileOwners.get(f)?.length ?? 0) > 1));
    return result;
  }, [rows]);

  if (uniqueInputs.length < 2) return null;

  const handleMergeWinner = async (wsId: string, targetBranch?: string) => {
    if (mergingId) return;
    setMergingId(wsId);
    setMergeError(null);
    try {
      const mkId = (p: string) => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${p}_${Date.now()}`);
      const pv = (await daemonClient.integrateCandidate({ commandId: mkId('prev'), winnerWorkspaceId: wsId, targetBranch, preview: true })) as any;
      const res = await daemonClient.integrateCandidate({
        commandId: mkId('merge'), winnerWorkspaceId: wsId, targetBranch,
        expected_target_head: pv?.current_target_head ?? pv?.target_head ?? pv?.expected_target_head, expected_winner_head: pv?.winner_head ?? pv?.expected_winner_head,
      });
      if (res.merge_success) {
        setMergedIds((prev) => ({ ...prev, [wsId]: res.merge_detail || 'Merged' }));
        emitAppEvent('custos:workspace-mutated');
      } else {
        setMergeError(res.merge_detail || res.merge_status || 'Candidate merge reported conflicts.');
      }
    } catch (err) {
      setMergeError(getErrorMessage(err, 'Failed to merge candidate worktree'));
    } finally {
      setMergingId(null);
    }
  };

  const inspectedRow = rows.find((r) => r.workspace_id === inspectedId) ?? null;

  return (
    <div className="rounded-xl border border-border-subtle bg-surface-1/85 overflow-hidden text-[11px]">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle/70 px-3 py-1.5 bg-surface-2/40">
        <div className="flex items-center gap-1.5 font-medium text-fg-editor">
          <GitBranch className="size-3.5 text-task-active shrink-0" />
          <span>Parallel Worktree Comparison Matrix ({uniqueInputs.length})</span>
        </div>
        <button
          type="button" onClick={() => void loadComparison()}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
        >
          <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />Refresh
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-border-subtle/60 font-mono text-[10px] uppercase text-fg-subtle">
              <th className="px-3 py-1.5">Worker / Branch</th>
              <th className="px-2.5 py-1.5">Files &amp; Overlap</th>
              <th className="px-2.5 py-1.5">Diff +/-</th>
              <th className="px-2.5 py-1.5">Status / Verifier</th>
              <th className="px-3 py-1.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle/50">
            {uniqueInputs.map((input) => {
              const row = rows.find((r) => r.workspace_id === input.workspaceId);
              const filesCount = row ? (row.modified_count ?? 0) + (row.untracked_count ?? 0) + (row.deleted_count ?? 0) : 0;
              const overlaps = overlapByWorkspace.get(input.workspaceId) ?? [];
              const stats = countDiffLines(row?.diff || '');
              const isMerged = Boolean(mergedIds[input.workspaceId]);
              return (
                <tr key={input.workspaceId} className="hover:bg-surface-2/40">
                  <td className="px-3 py-1.5">
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => onOpenWorkspace?.(input.workspaceId)} className="font-medium text-fg-editor hover:underline cursor-pointer truncate max-w-[140px]">
                        {row?.name || input.label || input.workspaceId}
                      </button>
                      <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted truncate max-w-[120px]">
                        {row?.branch || input.branch || 'worktree'}
                      </span>
                    </div>
                  </td>
                  <td className="px-2.5 py-1.5 font-mono text-[10px]">
                    <div className="flex items-center gap-1.5">
                      <span className="text-fg-editor">{filesCount} files</span>
                      {overlaps.length > 0 ? (
                        <span title={`Overlapping files: ${overlaps.join(', ')}`} className="inline-flex items-center gap-0.5 rounded border border-task-blocked/35 bg-task-blocked/10 px-1.5 py-0.5 text-[10px] text-task-blocked">
                          <AlertTriangle className="size-2.5 shrink-0" />Overlap ({overlaps.length})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 rounded border border-task-active/30 bg-task-active/10 px-1.5 py-0.5 text-[10px] text-task-active">
                          <ShieldCheck className="size-2.5 shrink-0" />Disjoint
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                    <span className="text-task-active">+{stats.add}</span>
                    <span className="text-fg-subtle mx-1">/</span>
                    <span className="text-task-failed">-{stats.del}</span>
                  </td>
                  <td className="px-2.5 py-1.5 font-mono text-[10px] text-fg-muted">
                    {isMerged ? <span className="text-task-active">merged</span> : <span>{input.verifierStatus || input.status || row?.status || 'ready'}</span>}
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button" onClick={() => setInspectedId((prev) => (prev === input.workspaceId ? null : input.workspaceId))}
                        className="inline-flex min-h-6 items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[10px] text-fg-editor hover:bg-surface-3 cursor-pointer"
                      >
                        <FileDiff className="size-3" />Inspect Diff
                      </button>
                      {stage && (
                        <button
                          type="button"
                          onClick={() =>
                            void stage.open({
                              key: `wt-diff-${input.workspaceId}`,
                              artifactId: `wt-diff-${input.workspaceId}`,
                              title: `${row?.branch || input.label || input.workspaceId} Diff`,
                              kind: 'diff',
                              domain: 'coding.patch',
                              content: row?.diff?.trim() || 'No uncommitted or branch diff lines.',
                              version: 1,
                              source: 'version',
                              workbenchId: 'coding',
                              workspaceId: input.workspaceId,
                            })
                          }
                          className="inline-flex min-h-6 items-center gap-1 rounded border border-workbench-accent/35 bg-workbench-accent/10 px-2 py-0.5 text-[10px] font-medium text-workbench-accent hover:bg-workbench-accent/20 cursor-pointer"
                        >
                          Stage Diff
                        </button>
                      )}
                      <button
                        type="button" disabled={Boolean(mergingId) || isMerged}
                        onClick={() => void handleMergeWinner(input.workspaceId, input.targetBranch)}
                        className="inline-flex min-h-6 items-center gap-1 rounded border border-task-active/35 bg-task-active/15 px-2 py-0.5 text-[10px] font-medium text-task-active hover:bg-task-active/25 disabled:opacity-45 cursor-pointer"
                      >
                        {mergingId === input.workspaceId ? <Loader2 className="size-3 animate-spin" /> : isMerged ? <Check className="size-3" /> : <GitMerge className="size-3" />}
                        {isMerged ? 'Merged' : 'Merge Winner'}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {mergeError && <div className="border-t border-task-failed/30 bg-task-failed/10 px-3 py-1.5 text-[10.5px] text-task-failed">{mergeError}</div>}
      {inspectedRow && (
        <div className="border-t border-border-subtle bg-surface-0 px-3 py-1.5 flex items-center justify-between gap-2 text-[10.5px]">
          <span className="font-mono text-fg-muted truncate">{inspectedRow.name} · {inspectedRow.branch}</span>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenWorkspace && (
              <button type="button" onClick={() => onOpenWorkspace(inspectedRow.workspaceId)} className="rounded border border-border-subtle bg-surface-2 px-2 py-0.5 font-medium text-fg-editor hover:bg-surface-3 cursor-pointer">Open Workspace Diff</button>
            )}
            <button type="button" onClick={() => setInspectedId(null)} className="text-fg-muted hover:text-fg-editor cursor-pointer">Close</button>
          </div>
        </div>
      )}
    </div>
  );
};

export const BlackboardAndWorktreeMatrix: React.FC<{
  roomId?: string; taskId?: string; workspaceId?: string; authorPersonaId?: string;
  candidates?: WorktreeCandidateInput[]; onOpenWorkspace?: (workspaceId?: string) => void;
}> = ({ roomId, taskId, workspaceId, authorPersonaId, candidates = [], onOpenWorkspace }) => (
  <div>
    <BlackboardArtifactBar roomId={roomId} taskId={taskId} workspaceId={workspaceId} authorPersonaId={authorPersonaId} />
    {candidates.length >= 2 && <div className="px-4 pt-2.5"><ParallelWorktreeMatrix candidates={candidates} onOpenWorkspace={onOpenWorkspace} /></div>}
  </div>
);
