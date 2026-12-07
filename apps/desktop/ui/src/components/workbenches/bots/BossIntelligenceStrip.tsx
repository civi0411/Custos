import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  GitFork,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';

export interface ProofReceiptSummary {
  id: string;
  verifier_id: string;
  status: string;
  passed: boolean;
  details?: string;
}

export interface BossOiExplainSummary {
  selected_topology?: string;
  estimated_tokens?: number;
  estimated_usd?: number;
  candidate_count?: number;
  rationale?: string;
  rejected?: Array<{ topology?: string; reason?: string }>;
}

export interface DualLedgerNodeSummary {
  id: string;
  title: string;
  role?: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'blocked' | string;
}

export interface BossDualLedgerSummary {
  objective?: string;
  topology?: string;
  nodes?: DualLedgerNodeSummary[];
  used_tokens?: number;
  budget_limit_tokens?: number;
  cached_read_tokens?: number;
}

export const TOPOLOGY_LABELS: Record<string, string> = {
  t0_direct: 'T0: Direct',
  t0direct: 'T0: Direct',
  direct_model: 'T0: Direct',
  directmodel: 'T0: Direct',
  t1_single_worker: 'T1: Single Worker',
  t1singleworker: 'T1: Single Worker',
  native_baseline: 'T1: Single Worker',
  nativebaseline: 'T1: Single Worker',
  t2_staged_pipeline: 'T2: Staged Pipeline',
  t2stagedpipeline: 'T2: Staged Pipeline',
  t3_read_fan_out: 'T3: Parallel Read Fan-Out',
  t3readfanout: 'T3: Parallel Read Fan-Out',
  t4_worktree: 'T4: Isolated Worktree Race',
  t4worktree: 'T4: Isolated Worktree Race',
  t5_lead_worker: 'T5: Lead + Workers',
  t5leadworker: 'T5: Lead + Workers',
  parallel_dag: 'T5: Lead + Workers',
  paralleldag: 'T5: Lead + Workers',
  t6_repair_loop: 'T6: Coder-Reviewer Repair Loop',
  t6repairloop: 'T6: Coder-Reviewer Repair Loop',
  t7_candidate_search: 'T7: Candidate Search',
  t7candidatesearch: 'T7: Candidate Search',
  t8_event_driven: 'T8: Event-Driven Orchestrator',
  t8eventdriven: 'T8: Event-Driven Orchestrator',
};

export function formatTopologyLabel(raw?: string): string {
  if (!raw) return 'Execution plan';
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  const compact = lower.replace(/[^a-z0-9]/g, '');
  if (TOPOLOGY_LABELS[lower]) return TOPOLOGY_LABELS[lower];
  if (TOPOLOGY_LABELS[compact]) return TOPOLOGY_LABELS[compact];
  if (lower.startsWith('t0')) return 'T0: Direct';
  if (lower.startsWith('t1')) return 'T1: Single Worker';
  if (lower.startsWith('t2')) return 'T2: Staged Pipeline';
  if (lower.startsWith('t3')) return 'T3: Parallel Read Fan-Out';
  if (lower.startsWith('t4')) return 'T4: Isolated Worktree Race';
  if (lower.startsWith('t5')) return 'T5: Lead + Workers';
  if (lower.startsWith('t6')) return 'T6: Coder-Reviewer Repair Loop';
  return trimmed;
}

function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(tokens);
}

export function mapDualLedger(
  rawLedger: any,
  usage: any,
  delegations: Array<{ id: string; personaId: string; prompt: string; status: string; workspaceName?: string }>,
  fallbackTopology?: string,
): BossDualLedgerSummary | null {
  const ledger = rawLedger && typeof rawLedger === 'object' ? rawLedger : null;
  const rawNodes: any[] = Array.isArray(ledger?.nodes)
    ? ledger.nodes
    : Array.isArray(ledger?.steps)
      ? ledger.steps
      : [];
  const nodes: DualLedgerNodeSummary[] =
    rawNodes.length > 0
      ? rawNodes.map((n: any, i: number) => ({
          id: String(n?.id ?? n?.node_id ?? `node-${i}`),
          title: String(n?.title ?? n?.label ?? n?.role ?? `Step ${i + 1}`),
          role: typeof n?.role === 'string' ? n.role : undefined,
          status: String(n?.status ?? 'pending'),
        }))
      : delegations.length > 1
        ? delegations.map((d) => ({
            id: d.id,
            title: d.workspaceName || `@${d.personaId}`,
            status: d.status,
          }))
        : [];
  const cachedReadTokens =
    typeof ledger?.cached_read_tokens === 'number'
      ? ledger.cached_read_tokens
      : typeof usage?.cached_read_tokens === 'number'
        ? usage.cached_read_tokens
        : undefined;
  const usedTokens =
    typeof ledger?.used_tokens === 'number'
      ? ledger.used_tokens
      : typeof usage?.total_tokens === 'number'
        ? usage.total_tokens
        : undefined;
  const budgetLimitTokens =
    typeof ledger?.budget_limit_tokens === 'number' ? ledger.budget_limit_tokens : undefined;
  const objective =
    typeof ledger?.objective === 'string' && ledger.objective.trim()
      ? ledger.objective.trim()
      : typeof ledger?.mission_objective === 'string' && ledger.mission_objective.trim()
        ? ledger.mission_objective.trim()
        : undefined;
  const topology = typeof ledger?.topology === 'string' ? ledger.topology : fallbackTopology;

  if (!objective && nodes.length === 0 && !(cachedReadTokens && cachedReadTokens > 0) && !budgetLimitTokens) {
    return null;
  }
  return {
    objective,
    topology,
    nodes,
    used_tokens: usedTokens,
    budget_limit_tokens: budgetLimitTokens,
    cached_read_tokens: cachedReadTokens,
  };
}

export function extractLiveDualLedger(
  snap: any,
  activities: any[],
  delegations: Array<{ id: string; personaId: string; prompt: string; status: string; workspaceName?: string }>,
  fallbackTopology?: string,
): BossDualLedgerSummary | null {
  let rawLedger = snap?.dual_ledger ?? snap?.mission_ledger ?? null;
  let cachedTokens = 0;
  let usedTokens: number | undefined;
  for (const act of activities) {
    const p = act?.payload && typeof act.payload === 'object' ? act.payload : {};
    if (act?.kind === 'dual_ledger' || act?.kind === 'mission_dag' || p.dual_ledger) {
      rawLedger = p.dual_ledger ?? p;
    }
    if (typeof p.cached_read_tokens === 'number') cachedTokens = Math.max(cachedTokens, p.cached_read_tokens);
    if (typeof p.usage?.cached_read_tokens === 'number') {
      cachedTokens = Math.max(cachedTokens, p.usage.cached_read_tokens);
    }
    if (typeof p.usage?.total_tokens === 'number') usedTokens = p.usage.total_tokens;
  }
  return mapDualLedger(
    rawLedger,
    { cached_read_tokens: cachedTokens || undefined, total_tokens: usedTokens },
    delegations,
    fallbackTopology,
  );
}

/**
 * Progressive-disclosure intelligence & Dual-Ledger strip for Boss & Multi-Agent turns:
 * 1. Collapsible OI Strategy + Dual-Ledger Mission DAG summary (Objective, Topology, Node progress, Token Budget & Cached-Token Savings)
 * 2. Deterministic Proof Receipt pills (VerificationClaim vclaim_*)
 */
export const BossIntelligenceStrip: React.FC<{
  explain?: BossOiExplainSummary | null;
  dualLedger?: BossDualLedgerSummary | null;
  proofs?: ProofReceiptSummary[];
  autonomyLevel?: string;
}> = ({ explain, dualLedger, proofs = [], autonomyLevel = 'l4_approver' }) => {
  const [open, setOpen] = useState(false);
  const nodes = Array.isArray(dualLedger?.nodes) ? dualLedger!.nodes! : [];
  const cachedTokens = typeof dualLedger?.cached_read_tokens === 'number' ? dualLedger.cached_read_tokens : 0;
  const hasExplain = Boolean(explain?.selected_topology || explain?.rationale);
  const hasDualLedger = Boolean(
    dualLedger &&
      (dualLedger.objective ||
        dualLedger.topology ||
        nodes.length > 0 ||
        cachedTokens > 0 ||
        typeof dualLedger.budget_limit_tokens === 'number' ||
        typeof dualLedger.used_tokens === 'number'),
  );
  const hasProofs = proofs.length > 0;
  if (!hasExplain && !hasDualLedger && !hasProofs) return null;

  const effectiveTopology = dualLedger?.topology || explain?.selected_topology;
  const autonomyBadge =
    autonomyLevel === 'l2_collaborator'
      ? 'Auto-run safe'
      : autonomyLevel === 'l3_consultant'
        ? 'Suggest only'
        : 'Ask before changes';

  const completedNodes = nodes.filter((n) => ['completed', 'done', 'succeeded', 'pass'].includes(String(n.status).toLowerCase())).length;

  return (
    <div className="space-y-1.5">
      {(hasExplain || hasDualLedger) && (
        <div className="rounded-lg border border-border-subtle bg-surface-1/75 overflow-hidden">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex w-full flex-wrap items-center gap-2 px-2.5 py-1.5 text-left text-[10.5px] text-fg-muted hover:text-fg-editor cursor-pointer"
            aria-expanded={open}
          >
            {open ? <ChevronDown className="size-3 shrink-0" /> : <ChevronRight className="size-3 shrink-0" />}
            <Cpu className="size-3 shrink-0 text-emerald-500 dark:text-amber-400" />
            <span className="rounded border border-border-subtle bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] font-medium text-fg-editor shrink-0">
              {formatTopologyLabel(effectiveTopology)}
            </span>
            {dualLedger?.objective && (
              <span className="truncate min-w-0 flex-1 font-sans text-[11px] text-fg-editor">
                {dualLedger.objective}
              </span>
            )}
            {nodes.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-editor shrink-0">
                <GitFork className="size-2.5 text-task-active" />
                {completedNodes}/{nodes.length} nodes
              </span>
            )}
            {(typeof dualLedger?.used_tokens === 'number' || typeof dualLedger?.budget_limit_tokens === 'number') ? (
              <span className="font-mono text-[10px] shrink-0">
                {typeof dualLedger?.used_tokens === 'number' ? formatCompactTokens(dualLedger.used_tokens) : '0'}
                {typeof dualLedger?.budget_limit_tokens === 'number'
                  ? ` / ${formatCompactTokens(dualLedger.budget_limit_tokens)} tok`
                  : ' tok'}
              </span>
            ) : typeof explain?.estimated_tokens === 'number' ? (
              <span className="font-mono shrink-0">~{formatCompactTokens(explain.estimated_tokens)} tok</span>
            ) : null}
            {typeof explain?.estimated_usd === 'number' && (
              <span className="font-mono shrink-0">${explain.estimated_usd.toFixed(3)}</span>
            )}
            {cachedTokens > 0 && (
              <span
                title={`${cachedTokens.toLocaleString()} prompt tokens served from prefix cache`}
                className="inline-flex items-center gap-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9.5px] text-emerald-700 dark:text-emerald-300 shrink-0"
              >
                <Zap className="size-2.5 shrink-0" />
                {formatCompactTokens(cachedTokens)} cached
              </span>
            )}
            <span className="ml-auto rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-muted shrink-0">
              {autonomyBadge}
            </span>
          </button>

          {nodes.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 border-t border-border-subtle/60 px-2.5 py-1.5 bg-surface-0/40">
              {nodes.map((node) => {
                const st = String(node.status || 'pending').toLowerCase();
                const isDone = st === 'completed' || st === 'done' || st === 'succeeded' || st === 'pass';
                const isRunning = st === 'running' || st === 'active' || st === 'in_progress';
                const isFailed = st === 'failed' || st === 'error' || st === 'blocked';
                return (
                  <span
                    key={node.id}
                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[9.5px] ${
                      isDone
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : isRunning
                          ? 'border-task-active/40 bg-task-active/10 text-task-active'
                          : isFailed
                            ? 'border-task-failed/35 bg-task-failed/10 text-task-failed'
                            : 'border-border-subtle bg-surface-2 text-fg-muted'
                    }`}
                  >
                    {isDone ? (
                      <Check className="size-2.5 shrink-0" />
                    ) : isRunning ? (
                      <Loader2 className="size-2.5 animate-spin shrink-0" />
                    ) : (
                      <span className="size-1.5 rounded-full bg-current shrink-0" />
                    )}
                    <span className="truncate max-w-[150px]">{node.title}</span>
                  </span>
                );
              })}
            </div>
          )}

          {open && (
            <div className="border-t border-border-subtle px-3 py-2 text-[11px] text-fg-muted space-y-1">
              {dualLedger?.objective && (
                <div className="text-fg-editor">
                  <span className="font-mono text-[10px] uppercase text-fg-subtle mr-1.5">Mission:</span>
                  {dualLedger.objective}
                </div>
              )}
              {explain?.rationale && <p className="text-fg-editor">{explain.rationale}</p>}
              {Array.isArray(explain?.rejected) && explain!.rejected!.length > 0 && (
                <div className="space-y-0.5 font-mono text-[10px]">
                  {explain!.rejected!.slice(0, 4).map((r, i) => (
                    <div key={i} className="truncate">
                      × {formatTopologyLabel(r.topology ?? 'candidate')}: {r.reason ?? 'pruned'}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {hasProofs && (
        <div className="flex flex-wrap items-center gap-1.5">
          {proofs.map((proof) => (
            <span
              key={proof.id}
              title={proof.details || `${proof.verifier_id} (${proof.id})`}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] ${
                proof.passed
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-task-failed/30 bg-task-failed/10 text-task-failed'
              }`}
            >
              {proof.passed ? <ShieldCheck className="size-3 shrink-0" /> : <ShieldAlert className="size-3 shrink-0" />}
              <span>{proof.verifier_id.replace(/_/g, ' ')}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
