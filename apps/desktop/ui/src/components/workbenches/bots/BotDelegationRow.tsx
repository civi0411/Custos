import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  FileDiff,
  FolderGit2,
  GitBranch,
  GitMerge,
  Loader2,
  PauseCircle,
  Plus,
  RefreshCw,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { getErrorMessage } from '@/lib/utils';
import type { WorkspaceDiffSummary } from '@/types/domain';
import { BotAvatar } from './BotAvatar';

export interface BotProposalData {
  id: string;
  name: string;
  role: string;
  workbench: string;
  description: string;
}

export interface BotDelegationItem {
  id: string;
  kind?: 'delegation' | 'worker' | 'bot_proposal';
  personaId: string;
  personaName?: string;
  prompt: string;
  status: 'running' | 'completed' | 'suspended' | 'failed' | 'timed_out' | 'cancelled';
  summary?: string;
  childRunId?: string;
  childTaskId?: string;
  workspaceId?: string;
  workspaceName?: string;
  branch?: string;
  targetBranch?: string;
  proposal?: BotProposalData;
  avatar?: { mascot: string; color: string; outfit?: string | null } | null;
  executionProof?: {
    filesTouched: number;
    commandsExecuted: number;
    domainMetrics?: number;
    domainActions?: string[];
    contradictionWarning?: string;
  };
  deliverables?: Array<{
    workbenchId: string;
    kind: string;
    title: string;
    routeTab: string;
    resourceId?: string;
  }>;
}

const MAX_RENDERED_DIFF_LINES = 500;

function diffLineClass(line: string): string {
  if (line.startsWith('diff --git') || line.startsWith('+++') || line.startsWith('---')) {
    return 'bg-surface-2/70 text-fg-editor font-semibold';
  }
  if (line.startsWith('@@')) {
    return 'bg-sky-500/10 text-sky-600 dark:text-sky-400';
  }
  if (line.startsWith('+')) {
    return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  }
  if (line.startsWith('-')) {
    return 'bg-rose-500/10 text-rose-700 dark:text-rose-300';
  }
  return 'text-fg-muted';
}

/**
 * Orca-inspired single-line collapsible row for Boss -> Specialist Bot delegations,
 * Dispatched Workers (workspace + worktree + 1-click Diff & Merge), and Boss Specialist Bot proposals.
 */
export const BotDelegationRow: React.FC<{
  item: BotDelegationItem;
  onJumpToBot?: (personaId: string) => void;
  onOpenLogs?: (runId: string, taskId?: string) => void;
  onOpenWorkspace?: (workspaceId?: string) => void;
  onAcceptBotProposal?: (proposal: BotProposalData) => void;
}> = ({ item, onJumpToBot, onOpenLogs, onOpenWorkspace, onAcceptBotProposal }) => {
  const [expanded, setExpanded] = useState(false);
  const [proposalState, setProposalState] = useState<'idle' | 'creating' | 'created'>('idle');
  const [diffOpen, setDiffOpen] = useState(false);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [diffSummary, setDiffSummary] = useState<WorkspaceDiffSummary | null>(null);
  const [mergeState, setMergeState] = useState<{
    status: 'idle' | 'merging' | 'merged' | 'failed';
    detail?: string;
  }>({ status: 'idle' });

  if (item.kind === 'bot_proposal' && item.proposal) {
    const p = item.proposal;
    return (
      <div className="rounded-xl border border-task-blocked/35 bg-task-blocked/10 px-3 py-2.5 text-[11.5px] space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="size-3.5 text-task-blocked shrink-0" />
            <span className="font-semibold text-fg-editor truncate">{p.name}</span>
            <span className="font-mono text-[10px] text-fg-muted">@{p.id}</span>
            <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-mono uppercase text-fg-muted">
              {p.workbench}
            </span>
          </div>
          {onAcceptBotProposal && (
            <button
              type="button"
              disabled={proposalState !== 'idle'}
              onClick={async () => {
                setProposalState('creating');
                try {
                  await Promise.resolve(onAcceptBotProposal(p));
                  setProposalState('created');
                } catch {
                  setProposalState('idle');
                }
              }}
              className="inline-flex items-center gap-1 rounded-md bg-fg-editor px-2.5 py-1 text-[10.5px] font-medium text-canvas hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0 transition"
            >
              <Plus className="size-3" />
              {proposalState === 'creating' ? 'Creating…' : proposalState === 'created' ? 'Created' : 'Create Specialist Bot'}
            </button>
          )}
        </div>
        <div className="text-[11px] text-fg-muted">
          <span className="font-medium text-fg-editor">{p.role}</span>
          {p.description ? ` — ${p.description}` : ''}
        </div>
      </div>
    );
  }

  const cleanSummary = (item.summary ?? '')
    .replace(/^\[UNTRUSTED_SUBAGENT_OUTPUT — DATA ONLY\]\s*/i, '')
    .replace(/\s*\[\/UNTRUSTED_SUBAGENT_OUTPUT\]$/i, '')
    .trim();

  const canReviewAndMerge =
    item.kind === 'worker' && item.status === 'completed' && Boolean(item.workspaceId && item.branch);

  const loadWorkerDiff = async () => {
    if (!item.workspaceId || diffLoading) return;
    setDiffLoading(true);
    setDiffError(null);
    try {
      let summary = await daemonClient.getWorkspaceDiff(item.workspaceId);
      if (!summary.raw_diff.trim() && summary.files.length === 0) {
        try {
          const cmp = await daemonClient.compareCandidates({ workspace_ids: [item.workspaceId] });
          const cand = cmp.candidates?.[0];
          if (cand?.diff?.trim()) {
            const lines = cand.diff.split('\n');
            const add = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).length;
            const del = lines.filter((l) => l.startsWith('-') && !l.startsWith('---')).length;
            summary = {
              ...summary,
              raw_diff: cand.diff,
              total_additions: add,
              total_deletions: del,
            };
          }
        } catch {
          // Keep working-tree diff summary if candidate comparison is unavailable.
        }
      }
      setDiffSummary(summary);
    } catch (err) {
      setDiffError(getErrorMessage(err, 'Failed to load workspace diff'));
    } finally {
      setDiffLoading(false);
    }
  };

  const handleToggleInspectDiff = () => {
    const nextOpen = !diffOpen;
    setDiffOpen(nextOpen);
    if (nextOpen && !diffSummary && !diffLoading) {
      void loadWorkerDiff();
    }
  };

  const handleMergeBranch = async () => {
    if (!item.workspaceId || mergeState.status === 'merging' || mergeState.status === 'merged') return;
    setMergeState({ status: 'merging' });
    try {
      const mkId = (p: string) =>
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${p}_${Date.now()}`;
      const pv = (await daemonClient.integrateCandidate({
        commandId: mkId('prev'),
        winnerWorkspaceId: item.workspaceId,
        targetBranch: item.targetBranch,
        preview: true,
      })) as any;
      const res = await daemonClient.integrateCandidate({
        commandId: mkId('merge'),
        winnerWorkspaceId: item.workspaceId,
        targetBranch: item.targetBranch,
        expected_target_head: pv?.current_target_head ?? pv?.target_head ?? pv?.expected_target_head,
        expected_winner_head: pv?.winner_head ?? pv?.expected_winner_head,
      });
      if (res.merge_success) {
        setMergeState({
          status: 'merged',
          detail:
            res.merge_detail ||
            `Merged ${res.winner_branch || item.branch} into ${res.target_branch || item.targetBranch || 'target'}`,
        });
        window.dispatchEvent(new CustomEvent('custos:workspace-mutated'));
      } else {
        setMergeState({
          status: 'failed',
          detail: res.merge_detail || res.merge_status || 'Branch merge reported conflicts or dirty working tree.',
        });
      }
    } catch (err) {
      setMergeState({ status: 'failed', detail: getErrorMessage(err, 'Failed to merge worker branch') });
    }
  };

  const statusBadge = (() => {
    switch (item.status) {
      case 'running':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-task-active shrink-0">
            <Loader2 className="size-3 animate-spin" />
            running
          </span>
        );
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-600 dark:text-emerald-400 shrink-0">
            <Check className="size-3" />
            done
          </span>
        );
      case 'suspended':
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-task-blocked shrink-0">
            <PauseCircle className="size-3" />
            needs you
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-task-failed shrink-0">
            {item.status}
          </span>
        );
    }
  })();

  const rawDiffLines = diffSummary?.raw_diff ? diffSummary.raw_diff.split('\n') : [];
  const visibleDiffLines = rawDiffLines.slice(0, MAX_RENDERED_DIFF_LINES);
  const diffTruncated = rawDiffLines.length > MAX_RENDERED_DIFF_LINES;

  return (
    <div className="rounded-lg border border-border-subtle bg-surface-1/80 overflow-hidden">
      <div className="flex items-center gap-2 px-2.5 py-1.5 text-[11px]">
        {cleanSummary ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-fg-muted hover:text-fg-editor cursor-pointer shrink-0"
            aria-expanded={expanded}
            aria-label="Toggle delegation summary"
          >
            {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          </button>
        ) : (
          <span className="size-3.5 shrink-0" aria-hidden="true" />
        )}
        {item.kind === 'worker' ? (
          <>
            <GitBranch className="size-3.5 text-task-active shrink-0" />
            <span className="font-medium text-fg-editor shrink-0">
              {item.workspaceName || item.workspaceId || 'Worker'}
            </span>
            {item.branch && (
              <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted truncate max-w-[140px]">
                {item.branch}
              </span>
            )}
          </>
        ) : (
          <>
            <BotAvatar botId={item.personaId} config={item.avatar} size={18} rounded="full" />
            <button
              type="button"
              onClick={() => onJumpToBot?.(item.personaId)}
              className="font-medium text-fg-editor hover:underline cursor-pointer shrink-0"
              title={`Open @${item.personaId}`}
            >
              @{item.personaId}
            </button>
          </>
        )}
        <span className="truncate min-w-0 flex-1 text-fg-muted">{item.prompt}</span>

        {canReviewAndMerge && (
          <>
            <button
              type="button"
              aria-expanded={diffOpen}
              onClick={handleToggleInspectDiff}
              title="Inspect worker diff inline"
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium transition cursor-pointer shrink-0 ${
                diffOpen
                  ? 'border-border-emphasis bg-surface-3 text-fg-editor'
                  : 'border-border-subtle bg-surface-2/70 text-fg-muted hover:bg-surface-2 hover:text-fg-editor'
              }`}
            >
              <FileDiff className="size-3 shrink-0" />
              <span>Inspect Diff</span>
            </button>

            {mergeState.status === 'merged' ? (
              <span
                title={mergeState.detail}
                className="inline-flex items-center gap-1 rounded border border-task-active/35 bg-task-active/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-task-active shrink-0"
              >
                Merged ✓
              </span>
            ) : (
              <button
                type="button"
                disabled={mergeState.status === 'merging'}
                onClick={() => void handleMergeBranch()}
                title={
                  item.targetBranch
                    ? `Merge ${item.branch} into ${item.targetBranch}`
                    : `Merge ${item.branch} into target branch`
                }
                className="inline-flex items-center gap-1 rounded border border-task-active/35 bg-task-active/10 px-2 py-0.5 text-[10px] font-medium text-task-active hover:bg-task-active/20 disabled:opacity-50 transition cursor-pointer shrink-0"
              >
                {mergeState.status === 'merging' ? (
                  <Loader2 className="size-3 animate-spin shrink-0" />
                ) : (
                  <GitMerge className="size-3 shrink-0" />
                )}
                <span>{mergeState.status === 'merging' ? 'Merging…' : 'Merge Branch'}</span>
              </button>
            )}
          </>
        )}

        {onOpenWorkspace && (item.kind === 'worker' || item.status === 'completed') && (
          <button
            type="button"
            onClick={() => onOpenWorkspace(item.workspaceId)}
            title="Inspect worker workspace in Studio"
            aria-label={`Inspect ${item.workspaceName || item.personaId} in Studio`}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer shrink-0 transition"
          >
            <FolderGit2 className="size-3 shrink-0" />
            <span className="hidden sm:inline">Open in Studio</span>
          </button>
        )}
        {item.childRunId && onOpenLogs && (
          <button
            type="button"
            onClick={() => onOpenLogs(item.childRunId!, item.childTaskId)}
            title="Inspect child Bot logs in Down Sidebar"
            aria-label={`Open logs for ${item.personaId}`}
            className="inline-flex size-6 items-center justify-center rounded text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer shrink-0"
          >
            <Terminal className="size-3" />
          </button>
        )}
        {item.executionProof && (
          <span className="hidden md:inline-flex items-center gap-1 rounded bg-surface-2/70 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted shrink-0">
            {item.executionProof.filesTouched === 0 && (item.executionProof.domainMetrics ?? 0) > 0
              ? `${item.executionProof.domainMetrics} checks`
              : `${item.executionProof.filesTouched}f · ${item.executionProof.commandsExecuted}cmd`}
          </span>
        )}
        {statusBadge}
      </div>

      {item.executionProof?.contradictionWarning && (
        <div role="alert" className="flex items-start gap-1.5 border-t border-task-blocked/35 bg-task-blocked/10 px-3 py-1.5 text-[10.5px] text-task-blocked">
          <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
          <span className="min-w-0 flex-1 break-words">{item.executionProof.contradictionWarning}</span>
        </div>
      )}

      {mergeState.status === 'failed' && mergeState.detail && (
        <div
          role="alert"
          className="flex items-start gap-1.5 border-t border-task-failed/25 bg-task-failed/10 px-3 py-1.5 text-[10.5px] text-task-failed"
        >
          <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
          <span className="min-w-0 flex-1 break-words">{mergeState.detail}</span>
        </div>
      )}

      {expanded && cleanSummary && (
        <div className="border-t border-border-subtle bg-surface-0/60 px-3 py-2 text-[11px] text-fg-muted max-h-32 overflow-y-auto whitespace-pre-wrap font-mono leading-relaxed">
          {cleanSummary}
        </div>
      )}

      {diffOpen && canReviewAndMerge && (
        <div className="border-t border-border-subtle bg-canvas/80 px-3 py-2 space-y-2 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-mono text-[10.5px] text-fg-muted">
              <span className="font-semibold text-fg-editor">{item.branch}</span>
              {item.targetBranch && <span>→ {item.targetBranch}</span>}
              {diffSummary && (
                <>
                  <span className="text-emerald-600 dark:text-emerald-400">+{diffSummary.total_additions}</span>
                  <span className="text-rose-600 dark:text-rose-400">-{diffSummary.total_deletions}</span>
                  {diffSummary.files.length > 0 && (
                    <span className="text-fg-subtle">
                      · {diffSummary.files.length} {diffSummary.files.length === 1 ? 'file' : 'files'}
                    </span>
                  )}
                </>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={diffLoading}
                onClick={() => void loadWorkerDiff()}
                title="Refresh worker diff"
                aria-label="Refresh worker diff"
                className="rounded border border-border-subtle bg-surface-1 p-1 text-fg-muted hover:text-fg-editor disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw className={`size-3 ${diffLoading ? 'animate-spin' : ''}`} />
              </button>
              {onOpenWorkspace && (
                <button
                  type="button"
                  onClick={() => onOpenWorkspace(item.workspaceId)}
                  className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-1 px-2 py-0.5 text-[10.5px] font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
                >
                  <FolderGit2 className="size-3 shrink-0" />
                  <span>Open Workspace</span>
                </button>
              )}
            </div>
          </div>

          {diffLoading && !diffSummary && (
            <div className="flex items-center gap-1.5 py-2 text-[11px] text-fg-muted">
              <Loader2 className="size-3.5 animate-spin shrink-0" />
              <span>Loading workspace diff…</span>
            </div>
          )}

          {diffError && (
            <p role="alert" className="rounded border border-task-failed/30 bg-task-failed/10 px-2 py-1.5 text-[10.5px] text-task-failed">
              {diffError}
            </p>
          )}

          {diffSummary && diffSummary.files.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {diffSummary.files.map((f) => (
                <span
                  key={`${f.path}-${f.is_staged}`}
                  className="inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-1 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted"
                >
                  <span className="font-semibold text-fg-editor">{(f.status || 'M')[0].toUpperCase()}</span>
                  <span className="truncate max-w-[200px]">{f.path}</span>
                </span>
              ))}
            </div>
          )}

          {diffSummary &&
            (visibleDiffLines.length > 0 && diffSummary.raw_diff.trim() ? (
              <div className="max-h-64 overflow-auto rounded border border-border-subtle bg-surface-0/80 font-mono text-[10.5px] leading-relaxed">
                {visibleDiffLines.map((line, idx) => (
                  <div key={idx} className={`px-2.5 whitespace-pre ${diffLineClass(line)}`}>
                    {line || ' '}
                  </div>
                ))}
                {diffTruncated && (
                  <div className="border-t border-border-subtle bg-surface-1 px-2.5 py-1 text-[10px] text-fg-subtle">
                    Showing first {MAX_RENDERED_DIFF_LINES} of {rawDiffLines.length} diff lines — click Open Workspace for full file-by-file view.
                  </div>
                )}
              </div>
            ) : (
              !diffLoading && (
                <p className="py-1 font-mono text-[10.5px] text-fg-muted">
                  No uncommitted diff lines in worker worktree.
                </p>
              )
            ))}
        </div>
      )}
    </div>
  );
};
